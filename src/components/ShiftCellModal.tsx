import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  Home,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import {
  CUSTOM_SHIFT_COLOR,
  calculateNetShiftMinutes,
  formatNetHours,
  sortShiftTemplatesForMatrix,
} from '../../shared/shifts';
import type { EffectiveShiftDisplay, Employee, ShiftTemplate } from '../../shared/types';
import type { UpsertShiftAssignmentInput } from '../lib/apiClient';
import { formatDateDe } from '../lib/format';

interface ShiftCellModalProps {
  employee: Employee;
  date: string;
  effective: EffectiveShiftDisplay;
  templates: ShiftTemplate[];
  currentUser: Employee;
  onClose: () => void;
  onSave: (input: UpsertShiftAssignmentInput) => Promise<void>;
  onDelete: (employeeId: string, date: string) => Promise<void>;
  onRequestSwap: (date: string) => void;
}

export function ShiftCellModal({
  employee,
  date,
  effective,
  templates,
  currentUser,
  onClose,
  onSave,
  onDelete,
  onRequestSwap,
}: ShiftCellModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const isOwn = currentUser.id === employee.id;
  const orderedTemplates = useMemo(() => sortShiftTemplatesForMatrix(templates), [templates]);

  const initialMode: 'template' | 'custom' =
    effective.assignment && !effective.assignment.templateId ? 'custom' : 'template';

  const [entryMode, setEntryMode] = useState<'template' | 'custom'>(initialMode);
  const [templateId, setTemplateId] = useState<string>(
    effective.assignment?.templateId ?? orderedTemplates[0]?.id ?? '',
  );
  const [customLabel, setCustomLabel] = useState<string>(
    effective.assignment?.customLabel ?? 'Individuell',
  );
  const [customStartTime, setCustomStartTime] = useState<string>(
    effective.assignment?.customStartTime ?? '08:00',
  );
  const [customEndTime, setCustomEndTime] = useState<string>(
    effective.assignment?.customEndTime ?? '12:30',
  );
  const [customBreakMinutes, setCustomBreakMinutes] = useState<number>(
    effective.assignment?.customBreakMinutes ?? 30,
  );
  const [note, setNote] = useState<string>(effective.assignment?.note ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customNetPreview = useMemo(() => {
    try {
      return formatNetHours(calculateNetShiftMinutes(customStartTime, customEndTime, customBreakMinutes));
    } catch {
      return '–';
    }
  }, [customStartTime, customEndTime, customBreakMinutes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (entryMode === 'template') {
        if (!templateId) {
          throw new Error('Bitte einen Schichttyp auswählen.');
        }
        await onSave({
          employeeId: employee.id,
          date,
          templateId,
          note: note.trim() || null,
        });
      } else {
        await onSave({
          employeeId: employee.id,
          date,
          templateId: null,
          customLabel: customLabel.trim() || 'Individuell',
          customStartTime,
          customEndTime,
          customBreakMinutes,
          note: note.trim() || null,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern der Schicht.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onDelete(employee.id, date);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Entfernen der Schicht.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#DDE3EC] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DDE3EC] px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-[#003B7A]">
              {employee.name} · {formatDateDe(date)}
            </h3>
            <p className="text-xs text-slate-500">
              {isAdmin ? 'Schicht zuweisen oder anpassen' : 'Schichtdetails'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* Homeoffice info */}
          {effective.blockInfo.isRemote && (
            <div className="flex items-center gap-2 rounded-xl border border-[#B6DCF5] bg-[#EBF6FD] px-3.5 py-2.5 text-xs text-[#0C63A3]">
              <Home className="h-4 w-4 shrink-0" />
              <span>
                <strong>Homeoffice</strong> genehmigt – Schichtzuweisung ist regulär erlaubt.
              </span>
            </div>
          )}

          {/* Pending absence notice */}
          {effective.blockInfo.pendingAbsence && !effective.blockInfo.blocked && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Es liegt ein <strong>ausstehender Abwesenheitsantrag</strong> für diesen Tag vor.
              </span>
            </div>
          )}

          {/* Hard block banner */}
          {effective.blockInfo.blocked && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <div className="flex items-center gap-2 font-semibold">
                <Lock className="h-4 w-4 shrink-0" />
                <span>
                  Tag gesperrt:{' '}
                  {effective.blockInfo.reason === 'holiday'
                    ? `Gesetzlicher Feiertag (${effective.blockInfo.holidayName})`
                    : `Genehmigte Abwesenheit (${effective.blockInfo.label})`}
                </span>
              </div>
              {effective.status === 'overridden_by_absence' && effective.assignment && (
                <p className="text-xs text-rose-700">
                  Ursprünglich geplante Schicht (<strong>{effective.label}</strong>,{' '}
                  {effective.startTime}–{effective.endTime}) wird durch die Abwesenheit überlagert, zählt
                  in der Fußzeile als <strong>0</strong> und bleibt im Hintergrund erhalten, falls der Antrag
                  storniert wird.
                </p>
              )}
              {isAdmin && effective.assignment && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hinterlegte Schicht endgültig entfernen
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Read-only view for employees OR blocked day */}
          {(!isAdmin || effective.blockInfo.blocked) && !effective.blockInfo.blocked && (
            <div className="space-y-3">
              {effective.status === 'active' ? (
                <div className="rounded-xl border border-[#DDE3EC] bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                      style={{ backgroundColor: effective.color ?? '#004B9B' }}
                    >
                      {effective.shortCode} · {effective.label}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                      <Clock className="h-3.5 w-3.5" />
                      {effective.startTime} – {effective.endTime} Uhr
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-slate-600">
                    <span>Pause: {effective.breakMinutes} Min.</span>
                    <span>Netto: {formatNetHours(effective.netMinutes)}</span>
                    {effective.assignment?.note && <span>Notiz: {effective.assignment.note}</span>}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Für diesen Tag ist keine Schicht eingetragen.</p>
              )}

              {isOwn && effective.status === 'active' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestSwap(date);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#004B9B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#003B7A]"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                    Schichttausch anfragen
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Admin editable form */}
          {isAdmin && !effective.blockInfo.blocked && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Mode switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setEntryMode('template')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    entryMode === 'template'
                      ? 'bg-white text-[#003B7A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Standard-Schicht
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode('custom')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    entryMode === 'custom'
                      ? 'bg-white text-[#A21CAF] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Individuelles Zeitfenster
                </button>
              </div>

              {entryMode === 'template' ? (
                <div className="grid grid-cols-2 gap-2">
                  {orderedTemplates.map((tpl) => {
                    const selected = templateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setTemplateId(tpl.id)}
                        className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                          selected
                            ? 'border-[#004B9B] bg-[#EBF2FA] ring-2 ring-[#004B9B]/20'
                            : 'border-[#DDE3EC] bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className="flex h-8 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                          style={{ backgroundColor: tpl.color }}
                        >
                          {tpl.shortCode}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {tpl.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {tpl.startTime}–{tpl.endTime} · {tpl.breakMinutes}m
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-fuchsia-200 bg-fuchsia-50/40 p-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Bezeichnung (optional)
                    </label>
                    <input
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="z. B. Teilzeit, Sonderdienst"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Start</label>
                      <input
                        type="time"
                        required
                        value={customStartTime}
                        onChange={(e) => setCustomStartTime(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Ende</label>
                      <input
                        type="time"
                        required
                        value={customEndTime}
                        onChange={(e) => setCustomEndTime(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Pause (Min.)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={customBreakMinutes}
                        onChange={(e) => setCustomBreakMinutes(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold text-white"
                      style={{ backgroundColor: CUSTOM_SHIFT_COLOR }}
                    >
                      IND · {customStartTime}–{customEndTime}
                    </span>
                    <span className="font-medium text-slate-600">Netto: {customNetPreview}</span>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Notiz (optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="z. B. Vertretung Rampe, Einarbeitung"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DDE3EC] pt-3">
                <div className="flex items-center gap-2">
                  {effective.assignment && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Entfernen
                    </button>
                  )}
                  {isOwn && effective.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestSwap(date);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE3EC] bg-white px-3 py-2 text-xs font-semibold text-[#003B7A] hover:bg-slate-50"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Tausch
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-[#DDE3EC] px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-xl bg-[#004B9B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#003B7A] disabled:opacity-50"
                  >
                    {submitting ? 'Speichert…' : 'Speichern'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
